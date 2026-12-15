from behave import given, when, then
from playwright.sync_api import expect

@given('I navigate to the website')
def step_navigate_to_website(context):
    context.po.open()

@when('I click the "Home" link')
def step_click_home_link(context):
    context.po.home_link.click()

@then("I should see the home page with the title 'Automation Practice Website' and the 'Automation Exercise' logo visible on the page")
def step_see_home_page(context):
    expect(context.page).to_have_title('Automation Practice Website')
    expect(context.po.automation_exercise_platform_link).to_be_visible()
