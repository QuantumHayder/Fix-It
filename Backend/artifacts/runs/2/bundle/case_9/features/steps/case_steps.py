from behave import given, when, then
from playwright.sync_api import expect

@given('I navigate to the website')
def step_navigate_to_website(context):
    context.po.open()

@when('I click the "Products" link')
def step_click_products_link(context):
    context.po.products_link.click()

@then("I should be redirected to the products page with the title 'Products'")
def step_see_products_page(context):
    expect(context.page).to_have_title('Products')
