from behave import given, when, then
from playwright.sync_api import expect

@given('I am on the page')
def step_open_page(context):
    context.po.open()

@when("I click the 'Home' link")
def step_click_home_link(context):
    context.po.home_link.click()

@then("I should be redirected to the home page https://automationexercise.com and see the title 'Automation Exercise'.")
def step_verify_home_page_and_title(context):
    expect(context.page).to_have_url('https://automationexercise.com')
    expect(context.page).to_have_title('Automation Exercise')
